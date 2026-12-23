import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineIn, openReader } from './support/reader.ts';

const BUILDER = 'v8/src/maglev/maglev-graph-builder.cc';

const CLICKS = [
  {
    title: 'a method call opens the body of the right class and overload',
    from: 'printing_visitor_->Process(',
    file: 'v8/src/maglev/maglev-regalloc.cc',
    word: 'Process',
    to: 'v8/src/maglev/maglev-graph-printer.cc',
    line: /MaglevPrintingVisitor::Process\(Phi\*/,
  },
  {
    title: 'a name created by a macro opens its entry in the list',
    from: 'Operation::kEqual',
    file: 'v8/src/maglev/maglev-reducer-inl.h',
    word: 'kEqual',
    to: 'v8/src/common/operation.h',
    line: /V\(Equal\)/,
  },
  {
    title: 'an accessor created by a macro opens the argument that named it',
    from: 'ToRegister(IndexInput())',
    file: 'v8/src/maglev/maglev-ir.cc',
    word: 'IndexInput',
    to: 'v8/src/maglev/maglev-ir.h',
    line: /DECLARE_INPUTS\(.*\bIndex\b/,
  },
  {
    title: 'arm64 code opens the arm64 version of a shared method',
    from: 'Move(',
    file: 'v8/src/maglev/arm64/maglev-ir-arm64.cc',
    word: 'Move',
    to: 'v8/src/maglev/arm64/maglev-assembler-arm64-inl.h',
    line: /MaglevAssembler::Move\(/,
  },
  {
    title: 'a Torque macro opens its definition in another file',
    from: 'Cast<FastJSArray>(src)',
    file: 'v8/src/builtins/typed-array-set.tq',
    word: 'FastJSArray',
    to: 'v8/src/objects/js-array.tq',
    line: /type FastJSArray extends/,
  },
  {
    title: 'a macro that Torque only declares opens the C++ behind it',
    from: 'SmiUntag(length)',
    file: 'v8/src/builtins/array-flat.tq',
    word: 'SmiUntag',
    to: 'v8/src/codegen/code-stub-assembler.cc',
    line: /CodeStubAssembler::SmiUntag\(/,
  },
  {
    title: 'a method declared in a header opens its body',
    from: 'BuildContinuationForPolymorphicPropertyLoad(',
    file: 'v8/src/maglev/maglev-graph-builder.h',
    word: 'BuildContinuationForPolymorphicPropertyLoad',
    to: BUILDER,
    line: /MaglevGraphBuilder::BuildContinuationForPolymorphicPropertyLoad/,
  },
  {
    title: 'a standard library call opens libc++',
    from: 'std::move(',
    file: BUILDER,
    word: 'move',
    to: 'v8/third_party/libc++/src/include/__utility/move.h',
    line: /\bmove\(/,
  },
  {
    title: 'a fixed-width integer opens the system header that defines it',
    from: 'uint32_t',
    file: BUILDER,
    word: 'uint32_t',
    to: 'v8/build/linux/debian_bullseye_amd64-sysroot/usr/include/x86_64-linux-gnu/bits/stdint-uintn.h',
    line: /uint32_t/,
  },
  {
    title: 'a member of a template parameter opens the parameter it depends on',
    from: 'P<Ts>::value',
    file: 'v8/src/base/template-meta-programming/list.h',
    word: 'value',
    to: 'v8/src/base/template-meta-programming/list.h',
    line: /template <typename\.\.\. Ts, template <typename> typename P>/,
  },
  {
    title: 'a flag the build defines opens the line in BUILD.gn that sets it',
    from: '#if V8_ENABLE_WEBASSEMBLY',
    file: 'v8/src/heap/factory.h',
    word: 'V8_ENABLE_WEBASSEMBLY',
    to: 'v8/BUILD.gn',
    line: /defines \+= \[ "V8_ENABLE_WEBASSEMBLY" \]/,
  },
  {
    title: 'a class the build generates opens the generated header',
    from: 'std::unique_ptr<V8RuntimeAgentImpl::CallFunctionOnCallback> callback',
    file: 'v8/src/inspector/v8-runtime-agent-impl.cc',
    word: 'CallFunctionOnCallback',
    to: 'v8/out/x64.index/gen/src/inspector/protocol/Runtime.h',
    line: /class .*CallFunctionOnCallback/,
  },
];

for (const { title, from, file, word, to, line } of CLICKS) {
  test(title, async t => {
    const reader = await openReader(t, `/${file}`);
    const number = await reader.lineOf(from);
    assert.match(await reader.textOf(number), new RegExp(word));
    const [target] = await reader.definitionOf(file, number, word);
    if (!target?.exact) return t.skip('this clone has no exact index');

    await reader.goto(`/${file}#L${number}`);
    await reader.clickWord(number, word);
    await reader.waitForFile(to);
    await reader.page.waitForFunction(start => location.hash !== `#L${start}`, number);
    assert.match(await reader.currentLine(), line);
  });
}

test('a local variable opens its own declaration', async t => {
  const reader = await openReader(t, `/${BUILDER}`);
  const start = await reader.lineOf('MaglevGraphBuilder::BuildContinuationForPolymorphicPropertyLoad(');
  const [target] = await reader.definitionOf(BUILDER, start + 3, 'continuation');
  if (!target?.exact) return t.skip('this clone has no exact index');

  await reader.goto(`/${BUILDER}#L${start}`);
  await reader.clickWord(start + 3, 'continuation');
  await reader.page.waitForFunction(line => location.hash === `#L${line}`, start + 1);
});

test('a call inside a template opens what each instance really calls', async t => {
  const file = 'v8/src/maglev/maglev-graph-processor.h';
  const reader = await openReader(t, `/${file}`);
  const number = await reader.lineOf('node_processor_.PreProcessBasicBlock(');
  const targets = await reader.definitionOf(file, number, 'PreProcessBasicBlock');
  if (!targets.some(d => d.path === 'v8/src/maglev/maglev-graph-printer.cc')) return t.skip('this clone has no template instances');
  assert.ok(targets.length > 5 && targets.every(d => d.exact));

  await reader.goto(`/${file}#L${number}`);
  await reader.clickWord(number, 'PreProcessBasicBlock');
  await reader.waitForFile(targets[0].path);
  assert.match(await reader.currentLine(), /PreProcessBasicBlock/);
});

test('a name born in a macro list is defined by its own entry', async t => {
  const file = 'v8/src/common/message-template.h';
  const reader = await openReader(t, `/${file}`);
  const number = await reader.lineOf('T(UnterminatedRegExp,');
  const targets = await reader.definitionOf(file, number, 'UnterminatedRegExp');
  assert.deepEqual(
    targets.map(d => [d.path, d.line, d.exact]),
    [[file, number, true]],
  );
});

test('a guess says when the code around it is not compiled in any build', async t => {
  const reader = await openReader(t, '/v8/src/base/platform/time.cc');
  const line = await reader.lineOf('TimeTicks ticks = GetSystemTicks();');
  const [inactive] = await reader.definitionOf('v8/src/base/platform/time.cc', line, 'GetSystemTicks');
  if (!inactive || inactive.exact) return t.skip('this clone has no exact index');
  assert.equal(inactive.why, 'inactive');
  const freebsd = 'v8/src/base/platform/platform-freebsd.cc';
  const [elsewhere] = await reader.definitionOf(freebsd, await lineIn(freebsd, 'if (sep != nullptr)'), 'sep');
  assert.equal(elsewhere?.why, 'uncompiled');
  const [compiled] = await reader.definitionOf(BUILDER, await lineIn(BUILDER, 'MaglevGraphBuilder::BuildCheckSmi('), 'BuildCheckSmi');
  assert.equal(compiled?.why, undefined);
});

test('a compiler builtin has no definition to jump to', async t => {
  const reader = await openReader(t, '/v8/src/base/compiler-specific.h');
  const path = 'v8/src/base/compiler-specific.h';
  const line = await lineIn(path, '#define V8_ALLOW_UNUSED __attribute__((unused))');
  assert.deepEqual(await reader.definitionOf(path, line, '__attribute__'), []);
  const [own] = await reader.definitionOf(path, line, 'V8_ALLOW_UNUSED');
  assert.equal(own?.line, line);
});

test('a std name in code no build compiles is guessed from the libc++ the compiler used elsewhere', async t => {
  const reader = await openReader(t, '/v8/src/base/platform/platform-win32.cc');
  const path = 'v8/src/base/platform/platform-win32.cc';
  const line = await lineIn(path, 'static std::vector<OS::SharedLibraryAddress> LoadSymbols(');
  const defs = await reader.definitionOf(path, line, 'vector', 'std');
  if (!defs.length) return t.skip('this clone has no exact index');
  assert.ok(defs.every(d => d.path.startsWith('v8/third_party/libc++/')));
  assert.equal(defs[0]?.why, 'uncompiled');
});
