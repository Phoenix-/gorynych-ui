'use strict';

// The Vite output is trusted build input, but URLs are limited to its asset directory.
function escapeAttribute(value) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function webviewHtml(html, cspSource, assetUri) {
  let count = 0;
  const rewritten = html.replace(/\b(src|href)="\.\/(assets\/[A-Za-z0-9._/-]+)"/g, (_, attribute, relative) => {
    if (relative.split('/').includes('..')) throw new Error('Invalid asset path');
    count++;
    return `${attribute}="${escapeAttribute(assetUri(relative))}"`;
  });
  if (!count || !/<head(?:\s[^>]*)?>/i.test(rewritten)) throw new Error('Invalid webview build');
  const source = escapeAttribute(cspSource);
  // Acpira uses blob workers for highlighting. No agent or remote network access is allowed.
  const policy = `default-src 'none'; script-src ${source}; style-src ${source} 'unsafe-inline'; font-src ${source}; img-src ${source} data: blob:; connect-src 'none'; worker-src blob: ${source}; base-uri 'none'; form-action 'none'`;
  return rewritten.replace(/<head(?:\s[^>]*)?>/i, match => `${match}<meta http-equiv="Content-Security-Policy" content="${policy}">`);
}

exports.webviewHtml = webviewHtml;
