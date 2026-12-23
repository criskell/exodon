export const EXAMPLES = [
  {
    id: 'hot',
    label: 'Função quente',
    code: `function add(a, b) { return a + b; }
for (let i = 0; i < 2000000; i++) add(i, 1);
print(add("a", 1));
`,
  },
  {
    id: 'type',
    label: 'Desotimização por tipo',
    code: `function withTax(price) {
  return price * 1.1;
}
for (let i = 0; i < 300000; i++) withTax(i);
print(withTax(100));
print(withTax("100"));
`,
  },
  {
    id: 'shape',
    label: 'Formato de objeto',
    code: `function area(p) {
  return p.x * p.y;
}
for (let i = 0; i < 100000; i++) area({ x: i, y: 2 });
print(area({ y: 2, x: 3 }));
`,
  },
  {
    id: 'osr',
    label: 'Laço longo (OSR)',
    code: `function count(n) {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += i % 7;
  return sum;
}
print(count(10000000));
`,
  },
];
