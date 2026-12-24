// Fallback automático si un servidor local sirve .wasm sin Content-Type: application/wasm
// o si instantiateStreaming falla en Android/WebView por cualquier otro motivo.
if (typeof WebAssembly !== 'undefined' && typeof WebAssembly.instantiateStreaming === 'function') {
  const nativeInstantiateStreaming = WebAssembly.instantiateStreaming.bind(WebAssembly);
  WebAssembly.instantiateStreaming = async function (source, importObject) {
    const response = await source;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.toLowerCase().includes('application/wasm')) {
      let fallbackResponse = null;
      try {
        fallbackResponse = response.clone();
      } catch {
        fallbackResponse = null;
      }
      if (fallbackResponse) {
        try {
          return await nativeInstantiateStreaming(Promise.resolve(response), importObject);
        } catch {
          const bytes = await fallbackResponse.arrayBuffer();
          return WebAssembly.instantiate(bytes, importObject);
        }
      }
    }
    const bytes = await response.arrayBuffer();
    return WebAssembly.instantiate(bytes, importObject);
  };
}
importScripts('./stockfish-19-lite-single.js');
