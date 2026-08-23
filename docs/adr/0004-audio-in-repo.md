# Audio assets live in the repo, deployed statically

Generated lesson mp3s (~100–120MB for v1's ~35 lessons at 64 kbps mono) are
committed to the repo and ship with the static deployment on Vercel — same
approach as the immersive-learner predecessor. Object storage (R2/S3) was
considered and deferred: it adds auth/CDN setup that a single-user app doesn't
need yet. Revisit if the corpus grows past what git/Vercel tolerate.
Offline caching is progressive: the PWA service worker caches a lesson on
first play (~3MB each); a download-all control comes later.
