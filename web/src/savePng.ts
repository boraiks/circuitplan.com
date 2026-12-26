// A picture to the student's own device, by the name of the circuit.
export function savePng(url: string, title: string, otherwise: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || otherwise}.png`;
  link.click();
}
