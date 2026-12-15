import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { fetchNowPlaying } from "../lib/spotifyService";
import { jsonResponse } from "../lib/httpResponse";

// Only joshspicer.com's "now listening" widget may read this cross-origin.
const corsHeaders = { "Access-Control-Allow-Origin": "https://joshspicer.com" };

export async function spotifyNowPlaying(
    _request: HttpRequest,
    context: InvocationContext,
): Promise<HttpResponseInit> {
    try {
        return jsonResponse(200, await fetchNowPlaying(context), corsHeaders);
    } catch (error) {
        context.error("Spotify now-playing request failed", error);
        return jsonResponse(502, { message: "Unable to fetch Spotify playback data" }, corsHeaders);
    }
}

app.http("spotify-now-playing", {
    methods: ["GET"],
    authLevel: "anonymous",
    route: "api/spotify",
    handler: spotifyNowPlaying,
});
