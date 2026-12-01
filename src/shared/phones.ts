import type { MobilePlatform } from './types';

/** Tailles réelles des deux plateformes : l'écran est rendu au pixel près, comme sur l'appareil.
 *  Partagé entre le moteur (consignes au modèle) et l'aperçu (cadre du téléphone). */
export const PHONES: Record<MobilePlatform, { label: string; w: number; h: number; radius: number; statusH: number; barH: number }> = {
  ios: { label: 'iPhone', w: 390, h: 844, radius: 44, statusH: 54, barH: 83 },
  android: { label: 'Android', w: 412, h: 915, radius: 32, statusH: 36, barH: 72 },
};
