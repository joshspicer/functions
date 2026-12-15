// (c) 2025 Josh Spicer <hello@joshspicer.com>
// https://joshspicer.com

import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { fetchNowPlaying } from "../lib/spotifyService";
import { fixedLengthResponse } from "../lib/httpResponse";
import { isBrowserUserAgent, generateTerminalOutput, SpotifyResponse } from "../lib/indexHelpers";

export async function index(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log(`Index function processed request for url "${request.url}"`);

    const userAgent = request.headers.get("user-agent") || "";
    const isBrowser = isBrowserUserAgent(userAgent);

    if (isBrowser) {
        // For browser users, redirect to main website
        return {
            status: 302,
            headers: {
                "Location": "https://joshspicer.com"
            }
        };
    }

    let spotifyData: SpotifyResponse | null = null;
    try {
        spotifyData = await fetchNowPlaying(context);
    } catch (error) {
        context.log(`Error fetching Spotify data: ${error}`);
    }
    const terminalOutput = generateTerminalOutput(spotifyData);
    return fixedLengthResponse(200, terminalOutput, "text/plain; charset=utf-8");
}

app.http('index', {
    methods: ['GET'],
    authLevel: 'anonymous', // public
    route: '/',
    handler: index
});
