# השרת של הקהילה

שרת הודעות (Nostr) וקבצים (Blossom) אחד, שרץ בחשבון Cloudflare של בעל הקהילה, במסלול החינמי.
בעל הקהילה מתקין אותו מלוח הבקרה, בלשונית "אחסון". הוא תמיד נוסף לשרתים הציבוריים ולא מחליף אותם.

- `src/` הקוד. `server.js` הוא אותו קוד ארוז לקובץ אחד, וזה מה שמותקן.
- `connect-worker.js` עוזר ההתקנה של SOS010. מותקן פעם אחת בחשבון Cloudflare של SOS, ולא שומר כלום.

מי מאושר ומי רשאי להסיר פוסט נקבע רק לפי הרשומות החתומות של הקהילה, באותם קבצים שהאתר משתמש בהם
(`group-control-state.js`, `membership-state.js`, `moderation-policy.js`). אם הם משתנים צריך לארוז מחדש
ולהעלות את `communityServerVersion` ב-`group-hosting-config.js`.

אריזה: `npx esbuild community-server/src/index.js --bundle --format=esm --platform=neutral --external:cloudflare:workers --charset=utf8 --minify --outfile=community-server/server.js` (דורש `nostr-tools@2.17.0`)

## מכסות

הודעות עד 800MB, קבצים עד 3.8GB (5 חלקים של 780MB), קובץ בודד עד 60MB. כשאין מקום, הישן ביותר נמחק.
