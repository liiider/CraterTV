// Web posters only use the Douban image CDN. Never follow redirects to a
// different destination. Live logos may belong to a private IPTV network.
export function isPosterUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password &&
      !url.port &&
      /^img\d*\.doubanio\.com$/.test(url.hostname)
    );
  } catch {
    return false;
  }
}

export function isRasterImage(type: string | null) {
  return /^(image\/(avif|bmp|gif|jpeg|png|webp|x-icon|vnd\.microsoft\.icon))$/i.test(
    type?.split(';')[0].trim() ?? ''
  );
}
