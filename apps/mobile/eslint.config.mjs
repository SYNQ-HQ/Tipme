import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['ios/**', 'android/**', '.expo/**', 'dist/**', 'node_modules/**'],
  },
  ...tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    rules: {
      // Assets are asked for with require() in React Native, and Metro's own config is CommonJS.
      '@typescript-eslint/no-require-imports': 'off',
      // A stand-in keeps the original's arguments, used or not.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_' },
      ],
    },
  },
);
