# Family Tree

A private family tree that works well on a phone. The whole tree fits on one screen; tap anyone to zoom in and see their relations, records and story.

**Open it:** https://david-mills.github.io/family-tree/

The people and scans in `data/` are encrypted in this repository (AES-256-GCM, with a key made from the family passphrase). They are decrypted only in the browser of someone who has the passphrase.

## How it works

- `index.html`, `app.js` and `style.css` are the app. There is no build step and no server.
- D3, TopoJSON and the map outline load only when the map opens. Their licences are in `licenses.txt`.
- `sw.js` keeps the app and any records already viewed available offline.
- Edits made in the app stay on that device.
- `tools/publish.mjs` creates `data/` from the private family file, which is never committed.
