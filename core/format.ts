export const kb = (b: number) => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB';
export const baseName = (n: string) => n.replace(/\.[^.]+$/, '');
