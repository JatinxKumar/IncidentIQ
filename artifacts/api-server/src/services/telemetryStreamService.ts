import { EventEmitter } from 'events';

const emitters: any = {};

export function publishTelemetry(row: any): void {
    if (!row || !row.repositoryId) return;
    const emitter = emitters[row.repositoryId];
    if (emitter) emitter.emit('telemetry', row);
}

export function subscribeTelemetry(repositoryId: string, listener: (row: any) => void): () => void {
    let emitter = emitters[repositoryId];
    if (!emitter) {
        emitter = new EventEmitter();
        emitter.setMaxListeners(0);
        emitters[repositoryId] = emitter;
    }
    emitter.on('telemetry', listener);
    return () => {
        emitter.removeListener('telemetry', listener);
    };
}
