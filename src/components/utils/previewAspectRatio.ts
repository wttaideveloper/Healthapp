import { Image } from "react-native";

/** A4 page ratio. Used when Image.resolveAssetSource is missing (web / Electron). */
const A4_ASPECT_RATIO = 1 / 1.414;

type AssetSize = { width?: number; height?: number } | null | undefined;

/**
 * Aspect ratio for the Print Questionnaire / Print Report preview.
 * Image.resolveAssetSource exists on iOS and Android. On web and Electron it is not
 * a function; calling it threw and the app showed "Something went wrong".
 */
export const previewAspectRatioFromAsset = (asset: number): number => {
  const resolve = (Image as { resolveAssetSource?: (source: number) => AssetSize }).resolveAssetSource;
  if (typeof resolve !== "function") return A4_ASPECT_RATIO;
  const size = resolve(asset);
  return size?.width && size?.height ? size.width / size.height : A4_ASPECT_RATIO;
};
