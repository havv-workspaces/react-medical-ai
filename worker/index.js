// medical-ai-web, the only public Worker: /api/* goes to the gateway, everything else is a static file.
export default {
  fetch(request, env) {
    return new URL(request.url).pathname.startsWith("/api/") ? env.GATEWAY.fetch(request) : env.ASSETS.fetch(request);
  },
};
