import { materialFor } from '~/ui/glass';

test('glass where the phone has it, blur on an older iPhone, a plain tile everywhere else', () => {
  expect(
    materialFor({ os: 'ios', liquid: true, lessTransparency: false }),
  ).toBe('glass');
  expect(
    materialFor({ os: 'ios', liquid: false, lessTransparency: false }),
  ).toBe('blur');
  expect(
    materialFor({ os: 'android', liquid: false, lessTransparency: false }),
  ).toBe('plain');
});
test('someone who asked their phone for less transparency gets none', () => {
  expect(materialFor({ os: 'ios', liquid: true, lessTransparency: true })).toBe(
    'plain',
  );
});
