/** 每天一個顏色，時間表、清單和地圖共用；超過六天就循環 */
export const dayColor = (index: number) => `var(--day-${(Math.max(0, index) % 6) + 1})`;
