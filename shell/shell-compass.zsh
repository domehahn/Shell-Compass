# Shows the folders you can go to as a list while you type `cd `. Load it from ~/.zshrc:
#   source ~/path/to/Shell-Compass/shell/shell-compass.zsh
# Down and Up choose, Enter goes there. The typed line changes only when you choose.

[[ -o interactive ]] && autoload -Uz is-at-least add-zle-hook-widget && is-at-least 5.3 || return 0
(( ${+_compass_names} )) && return 0

typeset -ga _compass_names=()
typeset -g _compass_seen= _compass_before= _compass_typed=
typeset -gi _compass_at=0

# Fills _compass_names with the folders that fit the line, and _compass_before with what stays in front.
_compass_find() {
  emulate -L zsh
  setopt extendedglob
  _compass_names=() _compass_at=0 _compass_typed=$BUFFER
  (( CURSOR == $#BUFFER )) || return
  [[ $BUFFER == (#b)([[:space:]]#(cd|chdir|pushd)[[:space:]]##)(*) ]] || return
  local front=$match[1] raw=$match[3]
  # Only a simple path: anything the shell would expand or split is left alone.
  [[ ${raw//\\?/} == *[\\\'\"\$\`\;\|\&\<\>\(\)\{\}\*\?\[\][:space:]]* || $raw == -* ]] && return
  local above= start=$raw
  [[ $raw == */* ]] && above=${raw%/*}/ start=${raw##*/}
  start=${(Q)start}
  [[ $start == (.|..|\~*) ]] && return
  local place=${(Q)above}
  [[ $above == \~/* ]] && place=$HOME/${place#\~/}
  [[ $above == \~* && $place == \~* ]] && return
  local -a first rest
  first=( ${place}(#i)${(b)start}*(N-/:t) )
  [[ -n $start ]] && rest=( ${place}(#i)?*${(b)start}*(N-/:t) )
  # A name may hold line breaks or escape codes; such folders are not offered.
  _compass_names=( ${(u)${(@)first:#*[[:cntrl:]]*}} ${(@)${(@)rest:#*[[:cntrl:]]*}:|first} )
  (( $#_compass_names == 1 )) && [[ $_compass_names[1] == $start ]] && _compass_names=()
  _compass_before=$front$above
}

_compass_show() {
  emulate -L zsh
  local -i rows=$(( LINES > 14 ? 10 : LINES > 6 ? LINES - 4 : 2 )) from=1 i
  (( _compass_at > rows )) && from=$(( _compass_at - rows + 1 ))
  local -a out
  local mark name
  local -i width=$(( COLUMNS > 24 ? COLUMNS - 4 : 20 ))
  for (( i = from; i < from + rows && i <= $#_compass_names; i++ )); do
    mark='  ' name=$_compass_names[i]
    (( i == _compass_at )) && mark='> '
    out+=( "$mark${name[1,width]}" )
  done
  (( $#_compass_names > rows )) && out+=( "  ($_compass_at/$#_compass_names)" )
  zle -M -- "${(pj:\n:)out}"
}

_compass_redraw() {
  if [[ $BUFFER$CURSOR != $_compass_seen ]]; then
    _compass_seen=$BUFFER$CURSOR
    local -i had=$#_compass_names
    _compass_find
    (( had && ! $#_compass_names )) && zle -M ''
  fi
  (( $#_compass_names )) && _compass_show
  return 0
}

_compass_choose() {
  emulate -L zsh
  _compass_at=$1
  if (( _compass_at )); then
    local name=$_compass_names[_compass_at] front=$_compass_before
    # `cd -1` and `cd +1` mean something else.
    [[ $name == [-+]* && $front == *[[:space:]] ]] && front+=./
    BUFFER=$front${(q)name}
  else
    BUFFER=$_compass_typed
  fi
  CURSOR=$#BUFFER
  _compass_seen=$BUFFER$CURSOR
}

# Without a list, the keys do what they did before.
_compass_down() {
  if (( $#_compass_names )); then _compass_choose $(( _compass_at < $#_compass_names ? _compass_at + 1 : 0 ))
  else zle ${_compass_keys[$KEYS]:-down-line-or-history}; fi
}
_compass_up() {
  if (( $#_compass_names && _compass_at )); then _compass_choose $(( _compass_at - 1 ))
  else zle ${_compass_keys[$KEYS]:-up-line-or-history}; fi
}
_compass_reset() { _compass_names=() _compass_seen= _compass_at=0 }

zle -N _compass_down
zle -N _compass_up
typeset -gA _compass_keys
() {
  local key old
  for key in $'\e[B' $'\eOB' $'\e[A' $'\eOA'; do
    old=${${(z)"$(bindkey -- $key)"}[2]}
    [[ $old == undefined-key ]] || _compass_keys[$key]=$old
    [[ $key == *B ]] && bindkey -- $key _compass_down || bindkey -- $key _compass_up
  done
}
add-zle-hook-widget line-init _compass_reset
add-zle-hook-widget line-pre-redraw _compass_redraw
