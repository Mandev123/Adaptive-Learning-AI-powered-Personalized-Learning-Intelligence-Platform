import * as DocumentPicker from "expo-document-picker";
import { Platform } from "react-native";

/** Read a picked Expo DocumentPicker asset as raw base64 across Web, iOS, and Android. */
export async function readPickedAssetAsBase64(
  asset: DocumentPicker.DocumentPickerAsset,
  webFileFallback?: File | null
): Promise<string> {
  if (asset.base64) {
    return asset.base64;
  }

  let blob: Blob | null = null;
  if (Platform.OS === "web") {
    blob = asset.file ?? webFileFallback ?? (asset.uri ? await (await fetch(asset.uri)).blob() : null);
  } else if (asset.uri) {
    blob = await (await fetch(asset.uri)).blob();
  }

  if (!blob) {
    throw new Error("Could not read bytes from the selected file.");
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not encode selected file."));
      }
    };
    reader.onerror = () => reject(new Error("Failed to read selected file."));
    reader.readAsDataURL(blob as Blob);
  });

  const commaIdx = dataUrl.indexOf(",");
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}
