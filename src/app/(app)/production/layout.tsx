import { requireMembership } from "@/lib/acl";

// Production's pages: their tabs are the stage strip's second row since 2026-12-10 (Production is a group of the Video
// stage in lib/stages.ts). Since 2026-12-11 each page draws its own head line, like the board — the shared
// "Production" head (ProductionHead) is gone.
export default async function ProductionLayout({ children }: { children: React.ReactNode }) {
  await requireMembership();
  return (
    <div>
      {children}
    </div>
  );
}
