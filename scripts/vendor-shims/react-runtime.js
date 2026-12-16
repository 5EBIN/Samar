// React for the Website maker's "Ready to deploy" React export (round 12, part 2): one classic script that sets the
// globals React and ReactDOMClient, so the exported site runs from a static host or a local folder with no build step.
// Built by scripts/vendor.mjs with rolldown from the pinned react, react-dom and scheduler; hashed in vendor.lock.json.
import * as React from 'react';
import * as ReactDOMClient from 'react-dom/client';
globalThis.React = React;
globalThis.ReactDOMClient = ReactDOMClient;
