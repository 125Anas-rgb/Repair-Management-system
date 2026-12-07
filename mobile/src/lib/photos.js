import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { API_URL, api, loadSession } from './api';

export const MAX_PHOTOS = 5; // per upload
export const MAX_PER_TICKET = 10;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Take a photo with the camera or choose from the gallery.
 * Returns [{ uri, name, type }] or [] if the user cancelled.
 * Throws an Error with a readable message when permission is refused.
 */
export async function pickPhotos(from, room) {
  if (room <= 0) return [];
  const options = { mediaTypes: ['images'], quality: 0.7 };
  let result;
  if (from === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera permission is off. Allow it in the phone settings to take photos.');
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) throw new Error('Photo access is off. Allow it in the phone settings to choose photos.');
    result = await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: room > 1, selectionLimit: room });
  }
  if (result.canceled) return [];
  return result.assets.slice(0, room).map((a, i) => {
    const type = TYPES.includes(a.mimeType) ? a.mimeType : 'image/jpeg';
    const ext = type.split('/')[1].replace('jpeg', 'jpg');
    return { uri: a.uri, type, name: a.fileName || `photo-${Date.now()}-${i}.${ext}` };
  });
}

async function buildForm(photos) {
  const body = new FormData();
  for (const p of photos) {
    if (Platform.OS === 'web') {
      // In a browser the picker gives a blob/data address: turn it into a real file.
      const blob = await (await fetch(p.uri)).blob();
      body.append('photos', new File([blob], p.name, { type: blob.type || p.type }));
    } else {
      body.append('photos', { uri: p.uri, name: p.name, type: p.type });
    }
  }
  return body;
}

/**
 * Send the form with XMLHttpRequest. Expo replaces the global fetch with its own version,
 * which cannot send phone files ({ uri, name, type }) and fails with
 * "Unsupported FormData implementation". React Native's XMLHttpRequest sends them correctly.
 */
function post(url, token, body) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // not JSON
      }
      resolve({ status: xhr.status, data });
    };
    xhr.onerror = () => reject(new Error('Cannot reach the server. Check your connection.'));
    xhr.send(body);
  });
}

/** Upload photos to a ticket (front desk). Returns { added, photos }. */
export async function uploadPhotos(ticketId, photos) {
  const send = async () => {
    const session = await loadSession();
    return post(`${API_URL}/tickets/${ticketId}/photos`, session?.accessToken, await buildForm(photos));
  };
  let res = await send();
  if (res.status === 401) {
    // The access token expired: any normal request refreshes it, then try once more.
    await api.get('/auth/me').catch(() => {});
    res = await send();
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(res.data?.error?.message || 'The photos could not be uploaded.');
  }
  return res.data;
}
