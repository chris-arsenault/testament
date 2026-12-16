import { applyPhysical, physical, stepShared, stepMs } from './shared-world.js';
export let shared;
export const watching = window.parent !== window && location.search === '?watch';
let publishing = false;
let channel;
export async function connect() {
    if (window.parent === window || !['?watch', '?play', '?test'].includes(location.search))
        return;
    await new Promise(resolve => {
        window.addEventListener('message', function receive(event) {
            if (event.source !== window.parent || event.data?.kind !== 'cathedral' || !event.ports[0])
                return;
            window.removeEventListener('message', receive);
            channel = event.ports[0];
            shared = event.data.state;
            publishing = event.data.publish === true;
            if (location.search === '?test')
                setInterval(() => { if (shared)
                    stepShared(shared); }, stepMs);
            else
                channel.onmessage = e => { shared = e.data; };
            // Opaque sandbox origins have no localStorage. The parent only accepts
            // the three game save keys and stores them apart from its own session.
            const values = new Map(Object.entries(event.data.save));
            Object.defineProperty(window, 'localStorage', { value: {
                    getItem: (key) => values.get(key) ?? null,
                    setItem(key, value) {
                        values.set(key, value);
                        if (!watching)
                            channel?.postMessage({ key, value });
                    }
                } });
            resolve();
        });
        window.parent.postMessage('cathedral-ready', '*');
    });
}
let last = '';
export function syncWorld(w) {
    if (!shared)
        return;
    applyPhysical(w, shared.physical);
    const now = JSON.stringify(physical(w));
    if (publishing && now !== last && now !== JSON.stringify(shared.physical))
        channel?.postMessage({ physical: physical(w) });
    last = now;
}
export function personalSave(w) {
    const copy = { ...w, events: [] };
    if (publishing)
        for (const key of Object.keys(physical(w)))
            delete copy[key];
    return JSON.stringify(copy);
}
