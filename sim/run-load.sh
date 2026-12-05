#!/bin/sh
PORT=8099 DATA_FILE=/tmp/loadstate.json node src/server.mjs >/tmp/srv.log 2>&1 & P=$!
sleep 1; BASE=http://127.0.0.1:8099 node sim/load-sim.mjs; kill $P
