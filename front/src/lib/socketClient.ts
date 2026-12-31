import * as protocols from '@/protocols';

const ids = new Map<string, string>();

/** One string per id: a raid repeats the same few in every one of its events. */
function shareIds(events: protocols.eventBase[]): void {
    if (ids.size > 20_000) ids.clear();
    const share = (id: string) => {
        const known = ids.get(id);
        if (known === undefined) ids.set(id, id);
        return known ?? id;
    };
    for (const e of events as (protocols.eventBase & { TargetId?: string; AttackerId?: string })[]) {
        e.Id = share(e.Id);
        if (e.TargetId) e.TargetId = share(e.TargetId);
        if (e.AttackerId) e.AttackerId = share(e.AttackerId);
    }
}

export class SocketClient {
    private socket?: WebSocket;
    private reconnectDelay = 1000;
    private closed = false;
    private static readonly MAX_RECONNECT_DELAY = 30000;

    public onConnect?: (isConnected: boolean) => void;
    public onEvent?: (events: protocols.eventBase[]) => void;

    constructor(private url: string) { }

    public connect() {
        if (this.closed || this.socket?.readyState === WebSocket.OPEN) {
            return;
        }

        const s = this.socket = new WebSocket(this.url);

        setTimeout(() => {
            if (s.readyState == WebSocket.CONNECTING) {
                console.log('connection timeout...');
                s.close();
                this.socket = undefined;
            }
        }, 5000);

        s.onopen = () => {
            console.log("socket open");
            this.reconnectDelay = 1000;
            this.onConnect?.(true);
        };

        s.onmessage = e => {
            const events = JSON.parse(e.data) as protocols.eventBase[];
            shareIds(events);
            this.onEvent?.(events);
        };

        s.onerror = e => {
            console.log('socket error', e);
            s.close();
        };

        s.onclose = e => {
            console.log('socket close', e);
            this.onConnect?.(false);
            this.socket = undefined;

            const delay = this.reconnectDelay;
            this.reconnectDelay = Math.min(
                this.reconnectDelay * 2,
                SocketClient.MAX_RECONNECT_DELAY,
            );
            setTimeout(() => this.connect(), delay);
        };
    }

    /** Closes the socket for good; no reconnect follows. */
    public close() {
        this.closed = true;
        this.socket?.close();
        this.socket = undefined;
    }
}
