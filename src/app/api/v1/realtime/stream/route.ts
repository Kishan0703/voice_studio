import { operationsStore } from "@/server/operations-store";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export const dynamic = "force-dynamic";

const encoder = new TextEncoder();

function encodeSnapshot(): Uint8Array {
  return encoder.encode(
    `event: snapshot\ndata: ${JSON.stringify(operationsStore.snapshot())}\n\n`,
  );
}

export async function GET(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  let unsubscribe: (() => void) | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encodeSnapshot());
      unsubscribe = operationsStore.subscribe((snapshot) => {
        controller.enqueue(
          encoder.encode(
            `event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`,
          ),
        );
      });
      heartbeat = setInterval(() => {
        controller.enqueue(encoder.encode(`: heartbeat ${Date.now()}\n\n`));
      }, 15_000);

      request.signal.addEventListener(
        "abort",
        () => {
          unsubscribe?.();
          if (heartbeat) clearInterval(heartbeat);
          controller.close();
        },
        { once: true },
      );
    },
    cancel() {
      unsubscribe?.();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream",
      "X-Accel-Buffering": "no",
    },
  });
}
