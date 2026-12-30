#!/usr/bin/env ruby
require 'fileutils'
require 'net/http'

ROOT = __dir__
V8 = ENV.fetch('V8', File.expand_path('~/devel/v8-upstream/v8'))
LINUX = ENV.fetch('LINUX', File.expand_path('~/devel/linux-upstream'))
PORT = ENV.fetch('PORT', '4710')
CACHE = ENV.fetch('XDG_CACHE_HOME', File.expand_path('~/.cache/exodon-4701'))
STATE = File.join(ROOT, 'target', 'run')
PID = File.join(STATE, 'exodon.pid')
LOG = File.join(STATE, 'exodon.log')
URL = "http://localhost:#{PORT}"

def step(*command, dir: ROOT)
  system(*command, chdir: dir, exception: true)
end

def running_pid
  pid = Integer(File.read(PID), exception: false)
  pid if pid && Process.kill(0, pid)
rescue Errno::ENOENT, Errno::ESRCH
  nil
end

def ready?
  Net::HTTP.get_response(URI("#{URL}/api/head")).is_a?(Net::HTTPSuccess)
rescue SystemCallError
  false
end

def wait_until_ready(pid)
  until ready?
    abort "exodon exited; see #{LOG}" unless Process.waitpid(pid, Process::WNOHANG).nil?
    sleep 1
  end
end

def start
  abort "exodon is already running at #{URL}" if running_pid
  step('pnpm', 'install', '--silent', dir: File.join(ROOT, 'web'))
  step('node', 'build.js', dir: File.join(ROOT, 'web'))
  step('nice', '-n', '10', 'cargo', 'build', '--release')
  FileUtils.mkdir_p(STATE)
  pid = spawn({ 'XDG_CACHE_HOME' => CACHE, 'EXODON_WEB' => File.join(ROOT, 'web') }, File.join(ROOT, 'target', 'release', 'exodon'), V8, LINUX, PORT, chdir: ROOT, out: LOG, err: LOG, pgroup: true)
  File.write(PID, pid)
  puts 'indexing V8 and Linux…'
  wait_until_ready(pid)
  Process.detach(pid)
  puts "exodon is up at #{URL}"
end

def stop
  pid = running_pid
  abort 'exodon is not running' unless pid
  Process.kill('TERM', -Process.getpgid(pid))
  sleep 0.2 while running_pid
  File.delete(PID)
  puts 'exodon stopped'
end

case ARGV.first
when nil, 'start' then start
when 'stop' then stop
when 'restart'
  stop if running_pid
  start
else abort 'usage: ./run.rb [start|stop|restart]'
end
