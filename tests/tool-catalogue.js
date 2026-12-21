import { z } from "zod";
/** The tools as /api/agent/tools lists them, for the checks that only need the names and the arguments. */
export const toolCatalogue = (tools) => tools.map((t) => ({ name: t.name, inputSchema: z.toJSONSchema(t.schema, { io: "input", unrepresentable: "any" }) }));
