const KEY = "readback-demo";

export function demoKeyFromLocation() {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("demo");
  if (fromUrl && /^[0-9a-f-]{36}$/.test(fromUrl)) {
    window.localStorage.setItem(KEY, fromUrl);
    return fromUrl;
  }
  const stored = window.localStorage.getItem(KEY);
  if (stored && /^[0-9a-f-]{36}$/.test(stored)) return stored;
  const key = crypto.randomUUID();
  window.localStorage.setItem(KEY, key);
  return key;
}

export function dashboardUrlWithDemo(key: string) {
  const url = new URL(window.location.origin + "/dashboard");
  url.searchParams.set("demo", key);
  return url.toString();
}
