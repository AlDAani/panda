import type { AppIcon } from '../../shared/appIcon'

/** One icon: upstream's other icons all show Yogurt's logo, which is a trademark. */
const TILE = './app-icon.png'
export const appIconImage = (_name: string): string => TILE
export function applyAppIcon(_value: unknown) {}
export const useAppIcon = (): AppIcon => 'dynamic'
export const appTile = (_icon: AppIcon, _dark: boolean): string => TILE
