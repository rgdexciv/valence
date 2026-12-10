/** An element's own CPK colour, for balls and other fills. */
export function cpk(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

/**
 * The element colour as text on a dark panel: unchanged when it is bright enough, otherwise
 * mixed towards white until it reaches 4.5:1 on the raised surface.
 */
export function swatch(color: number): string {
  const rgb = [(color >> 16) & 255, (color >> 8) & 255, color & 255].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  if (lum >= 0.21) return cpk(color);
  const t = (0.215 - lum) / (1 - lum);
  const out = rgb.map((v) => {
    const c = v + (1 - v) * t;
    return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
  });
  return `rgb(${out.join(" ")})`;
}
