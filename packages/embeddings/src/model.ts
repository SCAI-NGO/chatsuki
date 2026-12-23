// SPDX-License-Identifier: AGPL-3.0-or-later
export const modelId = "Snowflake/snowflake-arctic-embed-m-v2.0";
export const dimensions = 768;

/** What a text is embedded as. The model wants a question marked as one; a document goes in as it is. */
export type Kind = "query" | "document";

export const asInput = (text: string, kind: Kind): string => (kind === "query" ? `query: ${text}` : text);
