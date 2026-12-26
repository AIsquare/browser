# Research Deck Chrome Extension

Independent Manifest V3 side-panel workspace. Tab inventory stays local until
the user explicitly selects **Organize Selected Tabs**. That action sends
selected metadata through the Express gateway to the backend triage model for
preliminary clustering; it does not send page contents, run synthesis/depth
scoring, or invoke billing.

## Development

```powershell
npm install
npm run dev
```

Load the generated extension from `dist/` in `chrome://extensions` with
Developer mode enabled. Production output is generated with `npm run build`.
Run service tests with `npm test`.

Start the Express gateway at port 3000 and the FastAPI pipeline on port 8000
before using triage. The default gateway base URL and standing host permission
are `http://localhost:3000`. To target another Express gateway, set
`VITE_API_BASE_URL` to its origin before running Vite or building, for example
`https://research.example.org`. The extension proxies triage only through this
gateway; it never contacts FastAPI directly. Triage results are stored locally
with the capture session and restored when the side panel is reopened.

Extraction-related permissions remain optional and are requested per selected
origin through `permissionsService`.
