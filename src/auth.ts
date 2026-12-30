import NextAuth, { CredentialsSignin, type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db, baseDb } from "@/lib/db";
import { env } from "@/lib/env";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
    } & DefaultSession["user"];
  }
}

const credentialsSchema = z.object({
  email: z.string().email().transform((s) => s.toLowerCase()),
  password: z.string().min(8),
});

/** The password was right and a code is needed (E-SEC-07) — the sign-in page asks for it. */
export class SecondFactorRequired extends CredentialsSignin { code = "second_factor"; }
/** The code (or the five-minute step) didn't pass. */
export class SecondFactorWrong extends CredentialsSignin { code = "second_factor_wrong"; }
/** A workspace of theirs signs in with Google only (E-SEC-08) — the password path refuses them. */
export class GoogleSignInRequired extends CredentialsSignin { code = "use_google"; }

const googleProvider = env.ENABLE_GOOGLE_SSO && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
  ? [
      Google({
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      }),
    ]
  : [];

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(baseDb),
  session: { strategy: "jwt" },
  // Empty → undefined, so a missing AUTH_SECRET makes Auth.js refuse requests
  // rather than sign sessions with something guessable (see lib/env.ts).
  secret: env.AUTH_SECRET || undefined,
  // Trust the host header so Auth.js derives the canonical URL from the incoming
  // request instead of requiring AUTH_URL to be set per environment. This means
  // switching domains (Railway subdomain → custom domain) needs no env change.
  trustHost: true,
  pages: {
    signIn: "/signin",
  },
  providers: [
    ...googleProvider,
    Credentials({
      name: "Email & password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(raw, request) {
        const { hit, ipFrom } = await import("@/lib/rate-limit");
        // Step two of a two-factor sign-in (E-SEC-07): the signed token step one
        // left, and a code. No password here — it was checked in step one.
        const r = (raw ?? {}) as Record<string, unknown>;
        const pending = typeof r.pending === "string" ? r.pending : "";
        if (pending) {
          const { readPending, checkSecondFactor } = await import("@/lib/two-factor");
          const userId = readPending(pending);
          if (!userId) throw new SecondFactorWrong();
          if (!(await hit("totpPerUser", userId)).ok) throw new SecondFactorWrong();
          const user = await db.user.findUnique({ where: { id: userId } });
          if (!user?.totpEnabledAt || !(await checkSecondFactor(user, String(r.code ?? "")))) throw new SecondFactorWrong();
          await db.user.update({ where: { id: user.id }, data: { lastActivityAt: new Date() } });
          return { id: user.id, email: user.email, name: user.name ?? undefined, image: user.image ?? undefined };
        }
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        // Guessing passwords is slowed per address and per account (E-SEC-10);
        // a limited attempt fails exactly like a wrong password.
        const ip = request?.headers ? ipFrom(request.headers) : "unknown";
        if (!(await hit("signinPerIp", ip)).ok || !(await hit("signinPerEmail", parsed.data.email)).ok) return null;
        const user = await db.user.findUnique({ where: { email: parsed.data.email } });
        if (!user || !user.passwordHash) return null;
        const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
        if (!ok) return null;
        const { mustUseGoogle } = await import("@/lib/access-policy");
        if (await mustUseGoogle(user)) throw new GoogleSignInRequired();
        // Two-factor on: the password alone doesn't sign in — the page asks for a code.
        if (user.totpEnabledAt) throw new SecondFactorRequired();
        await db.user.update({ where: { id: user.id }, data: { lastActivityAt: new Date() } });
        return { id: user.id, email: user.email, name: user.name ?? undefined, image: user.image ?? undefined };
      },
    }),
  ],
  events: {
    async signIn({ user }) {
      if (!user.id) return;
      const { forgetSomeoneElsesDevice } = await import("@/lib/device-alerts");
      await forgetSomeoneElsesDevice(user.id).catch(() => undefined);
    },
    // This browser's alerts end with the session: the next person to use it must not see this one's.
    async signOut() {
      const { forgetThisDevice } = await import("@/lib/device-alerts");
      await forgetThisDevice().catch(() => undefined);
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.signedInAt = Date.now();
        return token;
      }
      // Incident mode (E-SEC-06): a session signed in before the operator's
      // "sign everyone out" is refused — returning null clears it. Sessions from
      // before this check existed carry no signedInAt and count as old. A failed
      // settings read never signs anyone out.
      try {
        const { sessionsValidAfter } = await import("@/lib/incident");
        const after = await sessionsValidAfter();
        if (after && Number(token.signedInAt ?? 0) < after) return null;
      } catch { /* keep the session */ }
      return token;
    },
    async session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      return session;
    },
  },
});
