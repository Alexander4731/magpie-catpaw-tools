import { test, expect } from "bun:test"
import { CatPawToolsAuthPlugin, _internal } from "./core.mjs"

test("a stalled client does not drain the upstream turn and cancellation closes it", async () => {
  const original = globalThis.fetch
  let pulls = 0, cancelled = false
  globalThis.fetch = async url => {
    if (!String(url).endsWith("/conversation/turn")) return new Response('{"code":0,"data":{"conversationId":"memory-test"}}')
    return new Response(new ReadableStream({
      pull(controller) {
        pulls++
        if (pulls > 1000) return controller.close()
        controller.enqueue(new TextEncoder().encode(`data:${JSON.stringify({ message: { type: "assistant", messageId: "m", model: "x", content: [{ type: "text", text: "x".repeat(pulls) }] } })}\n\n`))
      },
      cancel() { cancelled = true },
    }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } })
  }
  try {
    _internal.forgetRateLimit()
    const { auth } = await CatPawToolsAuthPlugin()
    const options = await auth.loader(async () => ({ type: "oauth", source: "manual", access: "memory-test" }))
    const response = await options.fetch("https://example.invalid/chat/completions", {
      method: "POST", body: JSON.stringify({ model: "longcat-2.0", stream: true, messages: [{ role: "user", content: "hi" }] }),
    })
    await new Promise(resolve => setTimeout(resolve, 30))
    const stalledPulls = pulls
    await response.body.cancel()
    expect(stalledPulls).toBeLessThanOrEqual(2)
    expect(cancelled).toBe(true)
  } finally { globalThis.fetch = original }
})
