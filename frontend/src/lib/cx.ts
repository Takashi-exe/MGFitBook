/** Join conditional class names: cx('a', cond && 'b'). */
export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}
