import { Blob as NodeBlob } from 'node:buffer'
import 'fake-indexeddb/auto'

// fake-indexeddb structured-clones values; jsdom's Blob is not cloneable and turns into `{}`.
// Node's Blob is spec-compatible for size/type/arrayBuffer/text and survives IndexedDB in tests.
globalThis.Blob = NodeBlob as unknown as typeof Blob

// jsdom does not implement these browser APIs that some components/modules touch.
if (typeof URL.createObjectURL !== 'function') {
  Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:test', configurable: true })
}
if (typeof URL.revokeObjectURL !== 'function') {
  Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true })
}
