import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { db } from "../db.js";

export async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply
) {
  try {
    await request.jwtVerify();
  } catch {
    return reply.status(401).send({ error: "Unauthorized" });
  }
  // A validly signed token whose user no longer exists (e.g. JWT_SECRET is
  // set and the in-memory store was reset) must not act as a ghost account.
  const { id } = request.user as { id: string };
  if (!db.users.getById(id)) {
    return reply.status(401).send({ error: "Unauthorized" });
  }
}

export function registerAuthHook(app: FastifyInstance) {
  app.decorate("authenticate", authenticate);
}
