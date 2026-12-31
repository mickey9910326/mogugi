// Only for native/tests/parity.rs: works out a log's numbers inside the UI's interpreter.
import { onHost } from './prelude';
import { golden } from './parityNumbers';

onHost('parity', log => __host.send('parity', JSON.stringify(golden(log))));
