#!/usr/bin/env python3
# Converts MediaPipe's Selfie Segmenter (selfie_segmenter.tflite, 256x256, Apache-2.0) to ONNX for Person mode in the
# background remover (Sebin, round 13 answer 2, 2026-12-16).
#
# Run it outside the repo, in a throwaway virtual environment. The repo has no Python dependencies:
#   python3 -m venv /tmp/venv-conv && /tmp/venv-conv/bin/pip install tflite==2.18.0 onnx==1.23.2 numpy
#   /tmp/venv-conv/bin/python -I scripts/models/selfie-tflite-to-onnx.py selfie_segmenter.tflite selfie_segmenter.onnx
#
# Written here for this one graph, not a general converter. It handles exactly the 11 operators the file uses and
# stops on anything else. The ONNX graph keeps the TFLite input and output layout (NHWC, float32, values 0..1 in and a
# person probability 0..1 out); inside, it runs in NCHW with one transpose at each end. The fp16 weights are widened
# to fp32 once here (the DEQUANTIZE ops), so the ONNX file is about twice the TFLite size.
import struct
import sys

import numpy as np
import onnx
import tflite
from onnx import TensorProto, helper, numpy_helper

OPS = {v: k for k, v in tflite.BuiltinOperator.__dict__.items() if not k.startswith('_')}
ACT = {0: None, 1: 'Relu', 3: 'Relu6'}  # TFLite fused activations this graph uses (NONE, RELU, RELU6)
F32, F16 = 0, 1


def main(src, dst):
    buf = open(src, 'rb').read()
    m = tflite.Model.GetRootAsModel(buf, 0)
    g = m.Subgraphs(0)
    tensor = lambda i: g.Tensors(i)
    name = lambda i: f't{i}'

    def data(i):
        t = tensor(i)
        b = m.Buffers(t.Buffer())
        if b is None or b.DataLength() == 0:
            return None
        raw = b.DataAsNumpy().tobytes()
        dt = {F32: np.float32, F16: np.float16, 2: np.int32}[t.Type()]
        return np.frombuffer(raw, dtype=dt).reshape(t.ShapeAsNumpy())

    consts = {}  # tensor index -> float32 numpy array (NHWC/TFLite layout)
    for i in range(g.TensorsLength()):
        d = data(i)
        if d is not None:
            consts[i] = d.astype(np.float32) if d.dtype == np.float16 else d

    nodes, inits = [], []
    n = [0]

    def uid(p):
        n[0] += 1
        return f'{p}_{n[0]}'

    def init(arr, p='c'):
        k = uid(p)
        inits.append(numpy_helper.from_array(np.ascontiguousarray(arr), k))
        return k

    def act(out_name, x, fused):
        if fused not in ACT:
            raise SystemExit(f'unsupported fused activation {fused}')
        if ACT[fused] is None:
            nodes.append(helper.make_node('Identity', [x], [out_name]))
        elif ACT[fused] == 'Relu':
            nodes.append(helper.make_node('Relu', [x], [out_name]))
        else:
            nodes.append(helper.make_node('Clip', [x, init(np.float32(0)), init(np.float32(6))], [out_name]))

    def pad_mode(p):  # TFLite Padding: SAME = 0, VALID = 1
        return 'SAME_UPPER' if p == 0 else 'VALID'

    def nchw_const(a):
        # Elementwise constants broadcast against NHWC; move their channel axis for NCHW.
        if a.ndim == 0:
            return a
        if a.ndim == 1:
            return a.reshape(-1, 1, 1)
        if a.ndim == 4:
            return a.transpose(0, 3, 1, 2)
        raise SystemExit(f'unsupported constant rank {a.ndim}')

    inp, out = g.Inputs(0), g.Outputs(0)
    nodes.append(helper.make_node('Transpose', ['input'], [name(inp)], perm=[0, 3, 1, 2]))

    for k in range(g.OperatorsLength()):
        op = g.Operators(k)
        code = m.OperatorCodes(op.OpcodeIndex())
        opn = OPS.get(max(code.BuiltinCode(), code.DeprecatedBuiltinCode()))
        ins = [op.Inputs(j) for j in range(op.InputsLength())]
        outs = [op.Outputs(j) for j in range(op.OutputsLength())]
        o = name(outs[0])
        opt = op.BuiltinOptions()

        if opn == 'DEQUANTIZE':
            consts[outs[0]] = consts[ins[0]]
            continue
        if opn == 'CONV_2D':
            p = tflite.Conv2DOptions(); p.Init(opt.Bytes, opt.Pos)
            w = consts[ins[1]].transpose(0, 3, 1, 2)  # OHWI -> OIHW
            args = [name(ins[0]), init(w, 'w')] + ([init(consts[ins[2]], 'b')] if len(ins) > 2 and ins[2] >= 0 else [])
            x = uid('conv')
            nodes.append(helper.make_node('Conv', args, [x], kernel_shape=list(w.shape[2:]), strides=[p.StrideH(), p.StrideW()],
                                          dilations=[p.DilationHFactor(), p.DilationWFactor()], auto_pad=pad_mode(p.Padding())))
            act(o, x, p.FusedActivationFunction())
        elif opn == 'DEPTHWISE_CONV_2D':
            p = tflite.DepthwiseConv2DOptions(); p.Init(opt.Bytes, opt.Pos)
            w = consts[ins[1]]  # 1, H, W, C*mult
            c_in = tensor(ins[0]).ShapeAsNumpy()[3]
            w = w.transpose(3, 0, 1, 2)  # C*mult, 1, H, W
            args = [name(ins[0]), init(w, 'w')] + ([init(consts[ins[2]], 'b')] if len(ins) > 2 and ins[2] >= 0 else [])
            x = uid('dw')
            nodes.append(helper.make_node('Conv', args, [x], kernel_shape=list(w.shape[2:]), strides=[p.StrideH(), p.StrideW()],
                                          dilations=[p.DilationHFactor(), p.DilationWFactor()], auto_pad=pad_mode(p.Padding()), group=int(c_in)))
            act(o, x, p.FusedActivationFunction())
        elif opn == 'HARD_SWISH':
            nodes.append(helper.make_node('HardSwish', [name(ins[0])], [o]))
        elif opn == 'RELU':
            nodes.append(helper.make_node('Relu', [name(ins[0])], [o]))
        elif opn == 'LOGISTIC':
            nodes.append(helper.make_node('Sigmoid', [name(ins[0])], [o]))
        elif opn == 'AVERAGE_POOL_2D':
            p = tflite.Pool2DOptions(); p.Init(opt.Bytes, opt.Pos)
            x = uid('pool')
            # TFLite averages over the valid pixels only, as ONNX does with count_include_pad=0.
            nodes.append(helper.make_node('AveragePool', [name(ins[0])], [x], kernel_shape=[p.FilterHeight(), p.FilterWidth()],
                                          strides=[p.StrideH(), p.StrideW()], auto_pad=pad_mode(p.Padding()), count_include_pad=0))
            act(o, x, p.FusedActivationFunction())
        elif opn in ('MUL', 'ADD'):
            cls = tflite.MulOptions if opn == 'MUL' else tflite.AddOptions
            p = cls(); p.Init(opt.Bytes, opt.Pos)
            a = [init(nchw_const(consts[i])) if i in consts else name(i) for i in ins]
            x = uid(opn.lower())
            nodes.append(helper.make_node('Mul' if opn == 'MUL' else 'Add', a, [x]))
            act(o, x, p.FusedActivationFunction())
        elif opn == 'RESIZE_BILINEAR':
            p = tflite.ResizeBilinearOptions(); p.Init(opt.Bytes, opt.Pos)
            hw = [int(v) for v in consts[ins[1]]]
            c = int(tensor(ins[0]).ShapeAsNumpy()[3])
            mode = 'align_corners' if p.AlignCorners() else 'half_pixel' if p.HalfPixelCenters() else 'asymmetric'
            sizes = init(np.array([1, c, hw[0], hw[1]], dtype=np.int64), 'sizes')
            nodes.append(helper.make_node('Resize', [name(ins[0]), '', '', sizes], [o], mode='linear', coordinate_transformation_mode=mode))
        elif opn == 'CUSTOM' and code.CustomCode() == b'Convolution2DTransposeBias':
            # MediaPipe's custom op. Options are TfLiteTransposeConvParams: padding (1 SAME, 2 VALID), stride_w, stride_h.
            raw = op.CustomOptionsAsNumpy().tobytes()
            padding, sw, sh = struct.unpack('<iii', raw[:12])
            w = consts[ins[1]]  # out, H, W, in
            w = w.transpose(3, 0, 1, 2)  # in, out, H, W (ONNX ConvTranspose)
            ih, iw = tensor(ins[0]).ShapeAsNumpy()[1:3]
            oh, ow = tensor(outs[0]).ShapeAsNumpy()[1:3]
            if padding != 1 or (oh, ow) != (ih * sh, iw * sw):
                raise SystemExit(f'unexpected transpose conv: padding {padding}, {ih}x{iw} -> {oh}x{ow}, stride {sh}x{sw}')
            kh, kw = w.shape[2:]
            # SAME: total pad = kernel - stride, the larger half at the end, as TFLite's transpose conv computes it.
            ph, pw = max(kh - sh, 0), max(kw - sw, 0)
            pads = [ph // 2, pw // 2, ph - ph // 2, pw - pw // 2]
            nodes.append(helper.make_node('ConvTranspose', [name(ins[0]), init(w, 'w'), init(consts[ins[2]], 'b')], [o],
                                          kernel_shape=[int(kh), int(kw)], strides=[sh, sw], pads=pads))
        else:
            raise SystemExit(f'operator {opn} is not handled; this script is for selfie_segmenter.tflite only')

    nodes.append(helper.make_node('Transpose', [name(out)], ['mask'], perm=[0, 2, 3, 1]))
    ishape, oshape = [int(v) for v in tensor(inp).ShapeAsNumpy()], [int(v) for v in tensor(out).ShapeAsNumpy()]
    graph = helper.make_graph(nodes, 'selfie_segmenter', [helper.make_tensor_value_info('input', TensorProto.FLOAT, ishape)],
                              [helper.make_tensor_value_info('mask', TensorProto.FLOAT, oshape)], initializer=inits)
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 17)], producer_name='localkit selfie-tflite-to-onnx.py')
    model.ir_version = 8
    onnx.checker.check_model(model)
    onnx.save(model, dst)
    print(f'{dst}: {len(nodes)} nodes, {len(inits)} initializers')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('usage: selfie-tflite-to-onnx.py selfie_segmenter.tflite selfie_segmenter.onnx')
    main(sys.argv[1], sys.argv[2])
