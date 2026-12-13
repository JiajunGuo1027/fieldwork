import { exchange } from "./channel.mjs";

// JSON over standard input, never through command-line arguments or logs.
try {
  const parts = [];
  let size = 0;
  for await (const x of process.stdin) {
    if ((size += x.length) > 49152) throw Error();
    parts.push(x);
  }
  const input = JSON.parse(
    Buffer.concat(parts)
      .toString("utf8")
      .replace(/^\uFEFF/, ""),
  );
  const data = await exchange(input);
  if (!data.ok) process.exitCode = 1;
  console.log(JSON.stringify(data));
} catch {
  process.exitCode = 1;
  console.log(
    JSON.stringify({ ok: false, error: "invalid_input_or_qa_unavailable" }),
  );
}
