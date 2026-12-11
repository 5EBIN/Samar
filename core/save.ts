'use client';
// Saves output with a same-origin blob: link. Nothing is uploaded.
export function saveFile(name: string, data: Blob | Uint8Array | ArrayBuffer, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('Saved ' + name);
}

export function toast(message: string) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = message;
  t.classList.add('show');
  clearTimeout((window as unknown as { __lkToast?: number }).__lkToast);
  (window as unknown as { __lkToast?: number }).__lkToast = window.setTimeout(() => t.classList.remove('show'), 2400);
}

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copy is blocked here'); }
}
