import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, View } from 'react-native';
import { API_URL, loadSession } from '../lib/api';

/**
 * A ticket photo. Photos are private, so the request carries the staff member's token.
 * On a phone the image loader sends the header itself; a web browser cannot, so there we
 * download the picture first and show it from memory.
 */
export default function AuthImage({ path, style, contain = false }) {
  const [source, setSource] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = null;
    (async () => {
      const session = await loadSession();
      const headers = session?.accessToken ? { Authorization: `Bearer ${session.accessToken}` } : {};
      const uri = `${API_URL}${path}`;
      if (Platform.OS !== 'web') {
        if (!cancelled) setSource({ uri, headers });
        return;
      }
      try {
        const res = await fetch(uri, { headers });
        if (!res.ok) return;
        objectUrl = URL.createObjectURL(await res.blob());
        if (!cancelled) setSource({ uri: objectUrl });
      } catch {
        // leave the grey box
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  if (!source) {
    return (
      <View style={[style, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#EDE6DA' }]}>
        <ActivityIndicator color="#94A3B8" />
      </View>
    );
  }
  return <Image source={source} style={style} resizeMode={contain ? 'contain' : 'cover'} />;
}
