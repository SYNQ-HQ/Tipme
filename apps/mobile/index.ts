import { LogBox } from 'react-native';
// First: the few browser things the shared logic expects (storage, window events, the API's address).
import './src/native/boot';
import 'expo-router/entry';

// Two of the website's files name each other; harmless, and not this app's to change.
LogBox.ignoreLogs([/Require cycle/]);
