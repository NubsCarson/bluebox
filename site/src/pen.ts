export function penOf(sheet: HTMLCanvasElement, how?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D {
  const pen = sheet.getContext("2d", how);
  if (pen === null) throw new Error("The browser gives no pen for this sheet.");
  return pen;
}
