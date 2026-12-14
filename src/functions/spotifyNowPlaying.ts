import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { authTableInput, authTableOutput, fetchNowPlaying } from "../lib/spotifyService";

export async function spotifyNowPlaying(
    _request: HttpRequest,
    context: InvocationContext,
): Promise<HttpResponseInit> {
    try {
        return {
            status: 200,
            jsonBody: await fetchNowPlaying(context),
        };
    } catch (error) {
        context.error("Spotify now-playing request failed", error);
        return {
            status: 502,
            jsonBody: { message: "Unable to fetch Spotify playback data" },
        };
    }
}

app.http("spotify-now-playing", {
    methods: ["GET"],
    authLevel: "anonymous",
    route: "api/spotify",
    extraInputs: [authTableInput],
    extraOutputs: [authTableOutput],
    handler: spotifyNowPlaying,
});
