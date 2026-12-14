import { app, HttpRequest, HttpResponseInit, InvocationContext, input, output } from "@azure/functions";

interface AuthEntity {
    Token?: string;
    Expiry?: string | Date;
}

interface SpotifyTokenResponse {
    access_token: string;
}

interface SpotifyTrack {
    name: string;
    artists: { name: string }[];
}

interface CurrentlyPlayingResponse {
    is_playing: boolean;
    currently_playing_type: string;
    item: SpotifyTrack | null;
}

interface RecentlyPlayedResponse {
    items: { track: SpotifyTrack }[];
}

interface NowPlaying {
    artistName: string;
    isPlaying: boolean;
    response: string;
    songName: string;
}

const authTableInput = input.table({
    tableName: "database",
    connection: "AzureWebJobsStorage",
    partitionKey: "primary",
    rowKey: "auth",
});

const authTableOutput = output.table({
    tableName: "database",
    connection: "AzureWebJobsStorage",
});

async function refreshAccessToken(context: InvocationContext): Promise<string> {
    const refreshToken = process.env.RefreshToken;
    const clientIdSecret = process.env.ClientIdSecret;
    if (!refreshToken || !clientIdSecret) {
        throw new Error("RefreshToken and ClientIdSecret app settings are required");
    }

    const response = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: {
            Authorization: `Basic ${clientIdSecret}`,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
            grant_type: "refresh_token",
            refresh_token: refreshToken,
        }),
    });

    if (!response.ok) {
        throw new Error(`Spotify token refresh failed with status ${response.status}`);
    }

    const token = await response.json() as SpotifyTokenResponse;
    if (!token.access_token) {
        throw new Error("Spotify token refresh response did not contain an access token");
    }

    context.extraOutputs.set(authTableOutput, {
        PartitionKey: "primary",
        RowKey: "auth",
        Token: token.access_token,
        Expiry: new Date(Date.now() + 55 * 60 * 1000),
    });

    return token.access_token;
}

async function getSpotifyData<T>(url: string, accessToken: string): Promise<T | undefined> {
    const response = await fetch(url, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
        },
    });

    if (response.status === 204) {
        return undefined;
    }
    if (!response.ok) {
        throw new Error(`Spotify request failed with status ${response.status}`);
    }
    return await response.json() as T;
}

async function getNowPlaying(accessToken: string): Promise<NowPlaying> {
    const currentlyPlaying = await getSpotifyData<CurrentlyPlayingResponse>(
        "https://api.spotify.com/v1/me/player/currently-playing",
        accessToken,
    );

    let track: SpotifyTrack | undefined;
    let isPlaying = false;

    if (currentlyPlaying?.is_playing && currentlyPlaying.currently_playing_type === "track" && currentlyPlaying.item) {
        track = currentlyPlaying.item;
        isPlaying = true;
    } else {
        const recentlyPlayed = await getSpotifyData<RecentlyPlayedResponse>(
            "https://api.spotify.com/v1/me/player/recently-played",
            accessToken,
        );
        track = recentlyPlayed?.items[0]?.track;
    }

    if (!track?.name || !track.artists[0]?.name) {
        throw new Error("Spotify did not return a playable or recently played track");
    }

    const artistName = track.artists[0].name;
    const songName = track.name;
    const response = isPlaying
        ? `Josh is currently listening to ${songName} by ${artistName} on spotify.`
        : `Josh last listened to ${songName} by ${artistName} on spotify.`;

    return { artistName, isPlaying, response, songName };
}

export async function spotifyNowPlaying(
    _request: HttpRequest,
    context: InvocationContext,
): Promise<HttpResponseInit> {
    try {
        const cachedAuth = context.extraInputs.get(authTableInput) as AuthEntity | undefined;
        const expiry = cachedAuth?.Expiry ? new Date(cachedAuth.Expiry) : undefined;
        const accessToken = cachedAuth?.Token && expiry && expiry > new Date()
            ? cachedAuth.Token
            : await refreshAccessToken(context);

        const body = JSON.stringify(await getNowPlaying(accessToken));
        return {
            status: 200,
            headers: {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(body).toString(),
            },
            body,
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
