import type { ReactNode } from 'react'
// Small stroke icons (24px grid, currentColor) so the UI does not depend on emoji glyphs.
type P = { size?: number }
const S = ({ size = 16, children }: P & { children: ReactNode }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
)
export const IChat = (p: P): JSX.Element => <S {...p}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></S>
export const ITable = (p: P): JSX.Element => <S {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M3 15h18M9 4v16" /></S>
export const ISpark = (p: P): JSX.Element => <S {...p}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 17l.7 1.8 1.8.7-1.8.7L19 22l-.7-1.8-1.8-.7 1.8-.7z" /></S>
export const IPlug = (p: P): JSX.Element => <S {...p}><path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5" /></S>
export const IShield = (p: P): JSX.Element => <S {...p}><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M9 12l2 2 4-4" /></S>
export const IPlus = (p: P): JSX.Element => <S {...p}><path d="M12 5v14M5 12h14" /></S>
export const IArrowUp = (p: P): JSX.Element => <S {...p}><path d="M12 19V5M6 11l6-6 6 6" /></S>
export const IStop = (p: P): JSX.Element => <S {...p}><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" /></S>
export const IChevron = (p: P): JSX.Element => <S {...p}><path d="M9 6l6 6-6 6" /></S>
export const ICode = (p: P): JSX.Element => <S {...p}><path d="M8 7l-5 5 5 5M16 7l5 5-5 5" /></S>
export const IBook = (p: P): JSX.Element => <S {...p}><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 19V5M8 7h7" /></S>
export const IClose = (p: P): JSX.Element => <S {...p}><path d="M6 6l12 12M18 6L6 18" /></S>
export const IPlay = (p: P): JSX.Element => <S {...p}><path d="M7 5l12 7-12 7z" /></S>
export const ITrash = (p: P): JSX.Element => <S {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></S>
export const IFile = (p: P): JSX.Element => <S {...p}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></S>
export const ILock = (p: P): JSX.Element => <S {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></S>
export const ICloud = (p: P): JSX.Element => <S {...p}><path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z" /></S>
export const IPulse = (p: P): JSX.Element => <S {...p}><path d="M3 12h4l3-7 4 14 3-7h4" /></S>
export const IGroups = (p: P): JSX.Element => <S {...p}><circle cx="8" cy="8" r="3" /><circle cx="17" cy="10" r="2.5" /><path d="M2 20a6 6 0 0 1 12 0M14 20a4 4 0 0 1 8 0" /></S>
export const ITarget = (p: P): JSX.Element => <S {...p}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></S>
export const INodes = (p: P): JSX.Element => <S {...p}><circle cx="6" cy="6" r="2.4" /><circle cx="18" cy="8" r="2.4" /><circle cx="9" cy="18" r="2.4" /><path d="M8.3 6.4l7.4 1.2M7 8.2l1.5 7.4M16.6 10l-5.8 6.4" /></S>
export const ICheck = (p: P): JSX.Element => <S {...p}><path d="M5 12l5 5L20 7" /></S>
export const IDownload = (p: P): JSX.Element => <S {...p}><path d="M12 4v12M6 11l6 6 6-6M4 20h16" /></S>
export const IRefresh = (p: P): JSX.Element => <S {...p}><path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7" /></S>
export const IPin = (p: P): JSX.Element => <S {...p}><path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8" /></S>
export const IPencil = (p: P): JSX.Element => <S {...p}><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" /></S>
export const IBookmark = ({ filled, ...p }: P & { filled?: boolean }): JSX.Element => <S {...p}><path d="M6 3.5h12v17l-6-4-6 4z" fill={filled ? 'currentColor' : 'none'} /></S>
export const ISearch = (p: P): JSX.Element => <S {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></S>
export const IGear = (p: P): JSX.Element => <S {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></S>
export const ISun = (p: P): JSX.Element => <S {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></S>
export const IMoon = (p: P): JSX.Element => <S {...p}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></S>
export const IMonitor = (p: P): JSX.Element => <S {...p}><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></S>
export const IUsers = (p: P): JSX.Element => <S {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></S>
export const IUser = (p: P): JSX.Element => <S {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></S>
export const IPuzzle = (p: P): JSX.Element => <S {...p}><path d="M10 4a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v4h-4v-2a2 2 0 1 0-4 0v2H6v-4H4a2 2 0 1 1 0-4h2V6h4z" /></S>
export const IFolder = (p: P): JSX.Element => <S {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></S>
export const IExternal = (p: P): JSX.Element => <S {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></S>
export const IZoomIn = (p: P): JSX.Element => <S {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5M11 8v6M8 11h6" /></S>
export const IZoomOut = (p: P): JSX.Element => <S {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5M8 11h6" /></S>
export const IExpand = (p: P): JSX.Element => <S {...p}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></S>
export const ICopy = (p: P): JSX.Element => <S {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h9" /></S>
export const IMore = (p: P): JSX.Element => <S {...p}><circle cx="5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="19" cy="12" r="1.3" fill="currentColor" /></S>
export const IGrid = (p: P): JSX.Element => <S {...p}><rect x="3" y="3" width="8" height="10" rx="2" /><rect x="13" y="3" width="8" height="6" rx="2" /><rect x="13" y="11" width="8" height="10" rx="2" /><rect x="3" y="15" width="8" height="6" rx="2" /></S>
export const IEdit = (p: P): JSX.Element => <S {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></S>
export const IGrip = (p: P): JSX.Element => <S {...p}><circle cx="9" cy="6" r="1.2" fill="currentColor" /><circle cx="15" cy="6" r="1.2" fill="currentColor" /><circle cx="9" cy="12" r="1.2" fill="currentColor" /><circle cx="15" cy="12" r="1.2" fill="currentColor" /><circle cx="9" cy="18" r="1.2" fill="currentColor" /><circle cx="15" cy="18" r="1.2" fill="currentColor" /></S>
export const IPalette = (p: P): JSX.Element => <S {...p}><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.6-2.2-.4-1.1.3-2.3 1.6-2.3H17a4 4 0 0 0 4-4c0-5-4-9.5-9-9.5z" /><circle cx="8" cy="11" r="1" fill="currentColor" /><circle cx="12" cy="7.5" r="1" fill="currentColor" /><circle cx="16" cy="11" r="1" fill="currentColor" /></S>
export const IShare = (p: P): JSX.Element => <S {...p}><path d="M12 15V4M8 8l4-4 4 4" /><path d="M5 13v6h14v-6" /></S>
export const IEye = (p: P): JSX.Element => <S {...p}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></S>
export const IBot = (p: P): JSX.Element => <S {...p}><rect x="4" y="8" width="16" height="12" rx="4" /><path d="M12 8V4M9 14v1M15 14v1M2 13v3M22 13v3" /><circle cx="12" cy="3.5" r="1" fill="currentColor" /></S>
