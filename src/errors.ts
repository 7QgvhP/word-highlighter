/** 例外から、表示用のエラー文を取り出す */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
