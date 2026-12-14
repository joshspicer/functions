import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { createSpotifyBindings, fetchNowPlaying } from "../lib/spotifyService";

const spotifyBindings = createSpotifyBindings();

export async function spotifyNowPlaying(
    _request: HttpRequest,
    context: InvocationContext,
): Promise<HttpResponseInit> {
    try {
        return {
            status: 200,
            jsonBody: await fetchNowPlaying(context, spotifyBindings.authTableInput, spotifyBindings.authTableOutput),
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
    extraInputs: [spotifyBindings.authTableInput],
    extraOutputs: [spotifyBindings.authTableOutput],
    handler: spotifyNowPlaying,
});
