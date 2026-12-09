// Run locally with a registered BAND application's dedicated relay credentials.
// This is a read-only permissions probe. It never reads or stores posts.
import { createBandApi } from "../../supabase/functions/band-posts-bridge/api.mjs";
try {
  const { BAND_POSTS_ACCESS_TOKEN, BAND_POSTS_BAND_KEY, BAND_POSTS_RELAY_USER_KEY } = process.env;
  const api = createBandApi({ accessToken:BAND_POSTS_ACCESS_TOKEN, bandKey:BAND_POSTS_BAND_KEY, approved:true });
  const result=await api.checkConnection(BAND_POSTS_RELAY_USER_KEY);
  console.log(JSON.stringify({ relayVerified:true, ...result }));
  if (!result.posting || !result.commenting || !result.deletion) process.exitCode=1;
} catch {
  console.error("BAND connection check failed. Verify the registered app, token, group key and relay identity. No posts were accessed.");
  process.exitCode=1;
}
