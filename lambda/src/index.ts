import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { REGION } from "./config";
import { createHandler, type BedrockLike } from "./handler";

let client: BedrockRuntimeClient | undefined;

/**
 * Lambda entry point: index.handler. The client is created on first use and reused between warm
 * invocations. Credentials come from the Lambda execution role. maxAttempts 2 keeps retries inside the deadline.
 */
export const handler = createHandler({
  getClient: (): BedrockLike => {
    client ??= new BedrockRuntimeClient({ region: REGION, maxAttempts: 2 });
    const c = client;
    return { send: (command, options) => c.send(command, options) };
  },
});
