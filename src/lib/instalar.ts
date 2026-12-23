// Android (Chrome) toma el nombre y el ícono del manifiesto de la página abierta. El link general tiene el genérico,
// así que una vez que se sabe de qué barbería es quien entró se lo lleva a /b/<slug>/ (la sesión se conserva).
export function rutaPropia(slug: string, actual: { pathname: string; search: string; hash: string }): string | null {
  const base = `/b/${slug}`;
  if (actual.pathname === base || actual.pathname.startsWith(`${base}/`)) return null;
  return `${base}/${actual.search}${actual.hash}`;
}

export async function pasarALinkPropio(slug: string): Promise<void> {
  const destino = rutaPropia(slug, window.location);
  if (!destino) return;
  try {
    // Solo si el link realmente responde (si no, se sigue donde se está y la app funciona igual).
    const r = await fetch(`/b/${slug}/manifest.webmanifest`);
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("manifest")) return;
  } catch {
    return;
  }
  window.location.replace(destino);
}
