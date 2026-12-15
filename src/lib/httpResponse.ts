import { HttpResponseInit } from "@azure/functions";

/**
 * Build a response with an explicit Content-Length.
 *
 * Without it the Functions host sends `Transfer-Encoding: chunked`, and if the
 * connection is torn down after the last byte but before the terminating chunk
 * (as seen in production), clients treat the response as failed. With an exact
 * length, clients know the body is complete as soon as the last byte arrives.
 */
export function fixedLengthResponse(
    status: number,
    body: string,
    contentType: string,
    headers: Record<string, string> = {},
): HttpResponseInit {
    return {
        status,
        headers: {
            ...headers,
            "Content-Type": contentType,
            "Content-Length": Buffer.byteLength(body).toString(),
        },
        body,
    };
}

export function jsonResponse(status: number, value: unknown, headers: Record<string, string> = {}): HttpResponseInit {
    return fixedLengthResponse(status, JSON.stringify(value), "application/json; charset=utf-8", headers);
}
