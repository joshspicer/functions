import { InvocationContext } from "@azure/functions";
import { TableClient } from "@azure/data-tables";
import { DefaultAzureCredential, ManagedIdentityCredential } from "@azure/identity";
import { SpotifyResponse } from "./indexHelpers";

interface AuthEntity {
    Token?: string;
    Expiry?: unknown;
}

interface SpotifyTokenResponse {
    access_token: string;
    expires_in?: number;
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

const AUTH_TABLE = "database";
const AUTH_PARTITION_KEY = "primary";
const AUTH_ROW_KEY = "auth";
// Refresh a little before Spotify's token actually expires.
const EXPIRY_SAFETY_MARGIN_MS = 5 * 60 * 1000;
// The table is only a cache: never let a slow storage/identity call hold up a request.
const TABLE_TIMEOUT_MS = 3000;

interface CachedToken {
    token: string;
    expiry: Date;
}

// Per-instance cache, so warm instances skip the table round trip entirely.
let memoryCache: CachedToken | undefined;
let tableClient: TableClient | undefined;

function getTableClient(): TableClient {
    if (tableClient) {
        return tableClient;
    }
    const connectionString = process.env.AzureWebJobsStorage;
    const isDevStorage = !!connectionString?.startsWith("UseDevelopmentStorage");
    if (connectionString && (isDevStorage || connectionString.includes("AccountName="))) {
        tableClient = TableClient.fromConnectionString(connectionString, AUTH_TABLE, {
            allowInsecureConnection: isDevStorage,
        });
        return tableClient;
    }
    // Identity-based connection (AzureWebJobsStorage__accountName or __*ServiceUri).
    const accountName = process.env.AzureWebJobsStorage__accountName
        ?? [process.env.AzureWebJobsStorage__blobServiceUri, process.env.AzureWebJobsStorage__queueServiceUri]
            .map((uri) => uri && /^https:\/\/([a-z0-9]+)\./i.exec(uri)?.[1])
            .find(Boolean);
    const tableServiceUri = process.env.AzureWebJobsStorage__tableServiceUri
        ?? (accountName ? `https://${accountName}.table.core.windows.net` : undefined);
    if (!tableServiceUri) {
        throw new Error("AzureWebJobsStorage is not configured");
    }
    const credential = process.env.AzureWebJobsStorage__clientId
        ? new ManagedIdentityCredential({ clientId: process.env.AzureWebJobsStorage__clientId })
        : new DefaultAzureCredential();
    tableClient = new TableClient(tableServiceUri, AUTH_TABLE, credential);
    return tableClient;
}

function parseExpiry(value: unknown): Date | undefined {
    if (value === undefined || value === null) {
        return undefined;
    }
    const raw = typeof value === "object" && !(value instanceof Date) && "value" in (value as object)
        ? (value as { value: unknown }).value
        : value;
    const date = new Date(raw as string | Date);
    return isNaN(date.getTime()) ? undefined : date;
}

function isValid(cached: CachedToken | undefined): cached is CachedToken {
    return !!cached && cached.expiry.getTime() > Date.now();
}

async function readCachedToken(context: InvocationContext): Promise<CachedToken | undefined> {
    try {
        const entity = await getTableClient().getEntity<AuthEntity>(AUTH_PARTITION_KEY, AUTH_ROW_KEY, {
            abortSignal: AbortSignal.timeout(TABLE_TIMEOUT_MS),
        });
        const expiry = parseExpiry(entity.Expiry);
        return entity.Token && expiry ? { token: entity.Token, expiry } : undefined;
    } catch (error) {
        if ((error as { statusCode?: number })?.statusCode !== 404) {
            context.warn("Unable to read cached Spotify token; refreshing instead", error);
        }
        return undefined;
    }
}

async function writeCachedToken(context: InvocationContext, cached: CachedToken): Promise<void> {
    try {
        const client = getTableClient();
        const abortSignal = AbortSignal.timeout(TABLE_TIMEOUT_MS);
        const entity = {
            partitionKey: AUTH_PARTITION_KEY,
            rowKey: AUTH_ROW_KEY,
            Token: cached.token,
            Expiry: cached.expiry,
        };
        try {
            await client.upsertEntity(entity, "Replace", { abortSignal });
        } catch (error) {
            // Only create the table when it is actually missing, so table-scoped roles are enough.
            if ((error as { statusCode?: number })?.statusCode !== 404) {
                throw error;
            }
            await client.createTable({ abortSignal });
            await client.upsertEntity(entity, "Replace", { abortSignal });
        }
    } catch (error) {
        // Caching is an optimisation: never fail the request because of it.
        context.warn("Unable to persist refreshed Spotify token", error);
    }
}

async function refreshAccessToken(context: InvocationContext): Promise<CachedToken> {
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

    const lifetimeMs = (token.expires_in ?? 3600) * 1000;
    const cached: CachedToken = {
        token: token.access_token,
        expiry: new Date(Date.now() + lifetimeMs - EXPIRY_SAFETY_MARGIN_MS),
    };
    await writeCachedToken(context, cached);
    return cached;
}

async function getAccessToken(context: InvocationContext): Promise<string> {
    if (isValid(memoryCache)) {
        return memoryCache.token;
    }
    const fromTable = await readCachedToken(context);
    memoryCache = isValid(fromTable) ? fromTable : await refreshAccessToken(context);
    return memoryCache.token;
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

async function getNowPlaying(accessToken: string): Promise<SpotifyResponse> {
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

export async function fetchNowPlaying(context: InvocationContext): Promise<SpotifyResponse> {
    return getNowPlaying(await getAccessToken(context));
}
