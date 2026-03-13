import { configureStore } from '@reduxjs/toolkit';
import authReducer from './authSlice';
import canvasReducer from './canvasSlice';

const store = configureStore({
  reducer: {
    auth: authReducer,
    canvas: canvasReducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: ['canvas/applyOperation'],
      },
    }),
  devTools: import.meta.env.MODE !== 'production',
});

export default store;
