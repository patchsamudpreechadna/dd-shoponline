import { acceptInvite, getUser, login, logout } from "@netlify/identity";

const headers = { "Cache-Control": "no-store" };

export default async (request: Request) => {
  if (request.method === "GET") {
    const user = await getUser();
    return Response.json({ manager: user?.roles?.includes("admin") ?? false }, { headers });
  }
  if (!["POST", "DELETE"].includes(request.method)) return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST, DELETE" } });
  if (request.headers.get("Origin") !== new URL(request.url).origin) return new Response(null, { status: 403, headers });
  if (request.method === "DELETE") {
    await logout();
    return new Response(null, { status: 204, headers });
  }

  try {
    const { email, password, invite } = await request.json();
    if (typeof password !== "string" || !password || password.length > 256) return new Response(null, { status: 400, headers });
    if (typeof invite === "string" && invite.length > 0 && invite.length <= 1000) {
      await acceptInvite(invite, password);
      return Response.json({ accepted: true }, { headers });
    }
    if (typeof email !== "string" || !email || email.length > 254) return new Response(null, { status: 400, headers });
    const user = await login(email, password);
    if (!user.roles?.includes("admin")) {
      await logout();
      return new Response(null, { status: 403, headers });
    }
    return Response.json({ manager: true }, { headers });
  } catch {
    return new Response(null, { status: 401, headers });
  }
};

export const config = { path: "/api/store-manager" };
