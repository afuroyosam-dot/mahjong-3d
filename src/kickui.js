/* 踢人按鈕只出現在開局前大廳座位；牌桌上的名牌在對局中永不顯示 ×。 */
export function lobbySeatKickVisible(ph, isHost, id, me) {
  return (ph | 0) === 0 && !!isHost && !!id && id !== me;
}

export function tableSeatKickVisible() {
  return false;
}

export function drawerKickVisible(ph, isHost, id, me) {
  return (ph | 0) !== 0 && !!isHost && !!id && id !== me;
}
