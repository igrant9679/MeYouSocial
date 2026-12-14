# How Publisher is built and started (2026-12-14, the owner's "move production off railway.json").
#
# Railway builds a Dockerfile it finds at the root. Until this file the recipe was railway.json + nixpacks.toml;
# Railway stops reading railway.json on 1 January 2027 and no longer offers the Nixpacks builder to new services
# (docs.railway.com/config-as-code). `npm run check:image` fails the build if the steps that must not be lost go missing.
#
# ⚠ Railway passes a service variable to a BUILD only when it is named here with ARG. Nothing read at build time
# needs one today (the only pages drawn at build are the icons and the manifest). At run time the app gets them all.
FROM node:24-bookworm-slim

# ffmpeg brings ffprobe, which the branded-short renderer needs and ffmpeg-static does not ship; unzip opens the
# Chrome download; Liberation is the face the post frames and image lockups are typeset in; the lib* packages are
# what headless Chrome links against.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates openssl unzip ffmpeg fontconfig fonts-liberation \
      libnss3 libnspr4 libasound2 libatk1.0-0 libatk-bridge2.0-0 libatspi2.0-0 libcups2 libglib2.0-0 \
      libgtk-3-0 libdbus-1-3 libdrm2 libgbm1 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 \
      libxrandr2 libpango-1.0-0 libcairo2 libx11-6 libxcb1 libxext6 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Chrome for branded shorts (~114 MB), before anything of ours is copied in, so a deploy normally reuses this layer.
# Its download has died for no stated reason (2026-11-18, two of four deploys), so it is tried three times, the last
# from an empty folder; search a failed build's log for "chrome step failed". Three failures fail the build on purpose:
# without Chrome, branded shorts would go to the paid cloud renderer and nobody would have decided that.
# The version is HF_VERSION in src/lib/branded-video/local-render.ts, which reads /app/.chrome-path.
RUN (npx --yes hyperframes@0.7.71 browser ensure \
     || (echo "chrome step failed, trying again in 10s" && sleep 10 && npx --yes hyperframes@0.7.71 browser ensure) \
     || (echo "chrome step failed again, last try in 30s" && sleep 30 && rm -rf /root/.cache/hyperframes \
         && npx --yes hyperframes@0.7.71 browser ensure) \
     || (echo "chrome step failed 3 times, giving up" && exit 1)) \
 && mv /root/.cache/hyperframes /opt/chrome \
 && find /opt/chrome -type f -name chrome-headless-shell | head -1 > /app/.chrome-path \
 && test -s /app/.chrome-path

# The schema comes first because installing runs `prisma generate`. Dev packages stay: the seed at start runs on tsx.
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .
RUN npm run build && rm -rf .next/cache

ENV NODE_ENV=production
# Migrations, then the seed, then the app (package.json "start:production").
CMD ["npm", "run", "start:production"]
