import { env, maskApiKey } from '../config/env.js';
import { aiService } from '../services/aiService.js';

async function main() {
  console.log('=== KIỂM TRA TÍCH HỢP GEMINI API - MINA AI ===');
  console.log(
    `1. Biến môi trường GEMINI_API_KEY: ${
      env.geminiApiKey ? `Đã tải (${maskApiKey(env.geminiApiKey)})` : 'CHƯA CÓ GIÁ TRỊ'
    }`,
  );

  if (!env.geminiApiKey) {
    console.error('Lỗi: Vui lòng điền GEMINI_API_KEY vào file backend/.env rồi chạy lại.');
    process.exit(1);
  }

  console.log('2. Đang kiểm tra kết nối và lấy danh sách model khả dụng thực tế...');
  const status = await aiService.checkStatus();
  console.log(`   Trạng thái: ${status.connected ? 'KẾT NỐI THÀNH CÔNG' : 'THẤT BẠI'}`);
  console.log(`   Chi tiết: ${status.message}`);

  if (!status.connected) {
    process.exit(1);
  }

  const models = await aiService.listModels(true);
  console.log(`3. Danh sách model trò chuyện khả dụng (${models.length} model):`);
  for (const m of models.slice(0, 10)) {
    console.log(
      `   - ${m.id} (${m.displayName})${m.freeTierFriendly ? ' [Free Tier Friendly]' : ''}`,
    );
  }

  const chosenModel = await aiService.resolveModel();
  console.log(`4. Model được chọn mặc định (ưu tiên Free Tier): ${chosenModel}`);

  console.log('5. Đang gửi câu hỏi thử nghiệm (streaming)...');
  process.stdout.write('   Phản hồi từ Gemini: ');
  const fullResponse = await aiService.streamChat(
    {
      model: chosenModel,
      history: [
        {
          role: 'user',
          content: 'Xin chào! Hãy giới thiệu ngắn gọn bằng tiếng Việt trong 2 câu bạn là ai.',
        },
      ],
      temperature: 0.5,
      maxOutputTokens: 256,
    },
    (chunk) => {
      process.stdout.write(chunk);
    },
  );
  console.log('\n');

  if (!fullResponse.trim()) {
    console.error('Lỗi: Không nhận được nội dung phản hồi từ Gemini.');
    process.exit(1);
  }

  console.log('=== KIỂM TRA HOÀN TẤT THÀNH CÔNG ===');
}

main().catch((err) => {
  const mapped = aiService.mapError(err);
  console.error(`Lỗi kiểm tra Gemini API [${mapped.code}]: ${mapped.message}`);
  process.exit(1);
});
