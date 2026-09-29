import { randomUUID } from "node:crypto";

import { createYoga } from "graphql-yoga";

import { authenticateRequest } from "@/lib/auth";
import { schema, type GraphQLContext } from "@/graphql/schema";

const yoga = createYoga<{
  req: Request;
  params?: Promise<Record<string, string>>;
}>({
  schema,
  graphqlEndpoint: "/api/graphql",
  landingPage: process.env.NODE_ENV !== "production",
  maskedErrors: false,
  fetchAPI: { Response },
  context: async ({ request }) => {
    const actor = await authenticateRequest(request);
    return {
      actor,
      request,
      requestId: randomUUID(),
    } satisfies GraphQLContext;
  },
});

async function guardQuerySize(request: Request) {
  const rawBody = await request.clone().text();
  if (rawBody.length > 25_000) {
    return new Response(
      JSON.stringify({
        errors: [
          {
            message: "GraphQL payload too large.",
            extensions: {
              code: "QUERY_TOO_COMPLEX",
            },
          },
        ],
      }),
      {
        status: 413,
        headers: {
          "content-type": "application/json",
        },
      },
    );
  }

  return null;
}

export async function GET(request: Request) {
  const blocked = await guardQuerySize(request);
  if (blocked) {
    return blocked;
  }

  const response = await yoga.handleRequest(request, { req: request });
  response.headers.set("x-request-id", randomUUID());
  return response;
}

export async function POST(request: Request) {
  const blocked = await guardQuerySize(request);
  if (blocked) {
    return blocked;
  }

  const response = await yoga.handleRequest(request, { req: request });
  response.headers.set("x-request-id", randomUUID());
  return response;
}
