(module
  (import "env" "memory" (memory 1 1))
  ;; Four independent float32 lanes, followed by a scalar tail.
  (func (export "dot") (param $a i32) (param $b i32) (param $n i32) (result f32)
    (local $lanes v128) (local $total f32)
    (block $reduce
      (loop $next
        (br_if $reduce (i32.lt_u (local.get $n) (i32.const 4)))
        (local.set $lanes (f32x4.add (local.get $lanes)
          (f32x4.mul (v128.load (local.get $a)) (v128.load (local.get $b)))))
        (local.set $a (i32.add (local.get $a) (i32.const 16)))
        (local.set $b (i32.add (local.get $b) (i32.const 16)))
        (local.set $n (i32.sub (local.get $n) (i32.const 4)))
        (br $next)))
    (local.set $total (f32.add
      (f32.add (f32x4.extract_lane 0 (local.get $lanes)) (f32x4.extract_lane 1 (local.get $lanes)))
      (f32.add (f32x4.extract_lane 2 (local.get $lanes)) (f32x4.extract_lane 3 (local.get $lanes)))))
    (block $done
      (loop $tail
        (br_if $done (i32.eqz (local.get $n)))
        (local.set $total (f32.add (local.get $total)
          (f32.mul (f32.load (local.get $a)) (f32.load (local.get $b)))))
        (local.set $a (i32.add (local.get $a) (i32.const 4)))
        (local.set $b (i32.add (local.get $b) (i32.const 4)))
        (local.set $n (i32.sub (local.get $n) (i32.const 1)))
        (br $tail)))
    (local.get $total)))
